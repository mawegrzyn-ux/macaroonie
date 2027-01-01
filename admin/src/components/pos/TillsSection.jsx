// src/components/pos/TillsSection.jsx
//
// Store tech > Tills (/pos/tills): the tablets and PCs that run the till app.
// Devices are set up one way, the installer's (migration 184): open the
// device's address (pos.<domain> for tills) and it shows a code and a QR
// code; type the code here (Add a till: the code, checked with
// POST /installer/lookup, then a name, then it is linked), or scan the QR code
// with a phone (the installer app). Replace the device puts a new one on a
// till that is already here; the old one stops. A till's settings are in one
// drawer, in groups by what staff notice; ?till=<id> opens one.
//
// Shared with Kitchen screens, Kiosks, Venue hub and Printers: ShownCodeField,
// LinkDeviceModal, LinkDeviceButton, ReusePick, RemovedDevices, TakeOff,
// InstallerLine, linkShownCode(), status(). And for one added before there is
// a device to link: LinkLater, WaitingAdded, addWaiting().

import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { Plus, MonitorSmartphone, Link2, Smartphone, RotateCcw } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { installerHref } from '@/lib/hosts'
import {
  Btn, Check, Chip, Drawer, EmptyPage, Field, Modal, NumberBox, Pick, Section, Segmented, inputCls,
} from '@/components/kit'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Fold } from './shared'
import { TechPage } from './TechPage'
import { CardMachinePick, useCardReaders } from './CardMachinesSection'
import { AskFirst, Facts, Step, Steps, WindowFoot, useAtVenue, useLiveSetup, useSetupChanged } from './deviceParts'
import { DEVICE_WORDS, agoWords, cap, codeProblem, deviceNow, devicesSentence, laterWords, tillLines } from '@shared/deviceWords.js'
import { RECEIPT_MODE_KEYS, ORDER_PROMPT_KEYS, streamReceiptMode, streamOrderPrompt } from '@shared/pos/tillSettings.js'

const MODES = [
  { value: 'table', label: 'Table service' },
  { value: 'counter', label: 'Counter' },
]

/** A code as the device shows it: ABC-DEF. */
export const tidyCode = v => {
  const raw = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
  return raw.length > 3 ? raw.slice(0, 3) + '-' + raw.slice(3) : raw
}
export const codeReady = c => /^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(c || '')

/**
 * The code the device shows, and how to get it: open the kind's address on
 * the device, type the code here. The same steps as the installer app;
 * scanning the QR code with a phone opens the installer instead.
 */
export function ShownCodeField({ setup, kind, value, onChange, autoFocus = false, onEnter }) {
  const w = DEVICE_WORDS[kind]
  return (
    <Steps testid="shown-code">
      {kind === 'hub' ? (
        <Step title="Install the hub on the mini PC">
          <p className="text-sm text-muted-foreground">When the installer finishes it shows a code of six letters and numbers. The hub's own page on that PC shows it too.</p>
        </Step>
      ) : (
        <Step title={'On the ' + w.on + ', open this address in Chrome'}>
          <p className="rounded-lg border bg-background px-3 py-3 text-base font-semibold break-all select-all" data-testid="device-address">{shortUrl(deviceUrl(setup, kind))}</p>
          <p className="text-sm text-muted-foreground">It shows a code of six letters and numbers, and a QR code. You can scan the QR code with a phone instead, and finish there.</p>
        </Step>
      )}
      <CodeStep kind={kind} value={value} onChange={onChange} autoFocus={autoFocus} onEnter={onEnter} />
    </Steps>
  )
}

/** The step with the box the code goes in, large. */
export function CodeStep({ kind, value, onChange, autoFocus = false, onEnter }) {
  return (
    <Step title="Type the code it shows">
      <input className={cn(inputCls, 'h-16 text-center font-mono !text-3xl font-bold tracking-[0.2em] uppercase placeholder:opacity-40')} value={value}
        onChange={e => onChange(tidyCode(e.target.value))} placeholder="ABC-DEF" autoComplete="off" autoCapitalize="characters" spellCheck={false}
        onKeyDown={e => { if (e.key === 'Enter' && codeReady(value)) onEnter?.() }}
        autoFocus={autoFocus} aria-label={'Code on the ' + DEVICE_WORDS[kind].one} data-testid="shown-code-input" />
    </Step>
  )
}

/** Links the device showing a code: a new one ({ name, settings }) or a new device for one already here ({ device_id }). */
export function linkShownCode(api, venueId, kind, code, rest) {
  return api.post(`/pos/venues/${venueId}/link`, { code, kind, ...rest })
}

/** Adds one that waits to be linked: { name, settings } and no code. */
export function addWaiting(api, venueId, kind, body) {
  return api.post(`/pos/venues/${venueId}/devices`, { kind, ...body })
}

/** Under the code in an Add window: the way on for someone with no device to link yet. */
export function LinkLater({ kind, onClick }) {
  return (
    <div className="border-t pt-4 flex flex-wrap items-center gap-3">
      <p className="flex-1 min-w-[14rem] text-sm">{laterWords(kind).ask}</p>
      <Btn onClick={onClick} data-testid="link-later">Link it later</Btn>
    </div>
  )
}

/** After one is added to be linked later: what to do when its device is there. */
export function WaitingAdded({ device, children, onAnother, onSettings, onClose }) {
  return (
    <Modal title={device.name + ' is added'} onClose={onClose} dirty={false} testid="device-added"
      footer={(
        <WindowFoot label="Done" onSave={onClose}>
          <Btn onClick={onAnother} data-testid="add-another">Add another</Btn>
          {onSettings && <Btn onClick={() => onSettings(device.id)}>Its settings</Btn>}
        </WindowFoot>
      )}>
      <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone={deviceNow(device).tone}>{deviceNow(device).word}</Chip> It waits here until you link it.</p>
      {children}
      <p className="text-sm">{laterWords(device.kind).then(device.name)}</p>
    </Modal>
  )
}

// The kind's devices a code can go on instead of making a new one: not linked
// first (disconnected, never set up), then linked, then taken off.
const REUSE_RANK = d => d.revoked_at ? 2 : d.paired ? 1 : 0
export function reusable(setup, kind) {
  return setup.devices.filter(d => d.kind === kind).sort((a, b) => REUSE_RANK(a) - REUSE_RANK(b))
}

/** What an Add window starts on: the kind's one device that isn't linked, when there is exactly one; else a new one. */
export function defaultReuse(setup, kind) {
  const open = setup.devices.filter(d => d.kind === kind && !d.revoked_at && !d.paired)
  return open.length === 1 ? open[0].id : null
}

/** The Add window's save button when the code goes on a device already here. */
export function reuseLabel(setup, id) {
  const d = setup.devices.find(x => x.id === id)
  return d?.revoked_at ? 'Bring back ' + d.name : 'Link it as ' + (d?.name || 'the one here')
}

// What happens to a device already here when a new one takes its place.
const reuseSays = d => d.revoked_at
  ? d.name + ' comes back with its name and settings. A setting that points at something deleted since, such as a printer or a card machine, is cleared.'
  : d.paired
    ? 'It keeps the name ' + d.name + ' and its settings. The device ' + d.name + ' is on now stops working.'
    : 'It keeps the name ' + d.name + ' and its settings.'

/**
 * In an Add window, after the code: a new till (kitchen screen, kiosk, hub)
 * or one already here, which then keeps its name, settings and short code.
 * value = the device's id, or null for a new one.
 */
export function ReusePick({ setup, kind, value, onChange }) {
  const list = reusable(setup, kind)
  if (!list.length) return null
  const what = DEVICE_WORDS[kind].one
  const picked = list.find(d => d.id === value)
  return (
    <div className="space-y-3" data-testid="reuse-pick">
      <Field group label={'Is it a new ' + what + '?'}>
        <Segmented value={value ? 'reuse' : 'new'} onChange={v => onChange(v === 'new' ? null : list[0].id)} options={[
          { value: 'new', label: 'A new ' + what },
          { value: 'reuse', label: 'One already here' },
        ]} />
      </Field>
      {value && (
        <div className="rounded-xl border divide-y overflow-hidden" role="group" aria-label={'Which ' + what}>
          {list.map(d => {
            const st = deviceNow(d)
            const on = d.id === value
            return (
              // kit-ok: a whole row that picks a device
              <button key={d.id} type="button" onClick={() => onChange(d.id)} aria-pressed={on} data-testid="reuse-row"
                className={cn('w-full flex flex-wrap items-center gap-3 px-3 py-2 min-h-[52px] text-left touch-manipulation', on ? 'bg-foreground text-background' : 'bg-background hover:bg-muted')}>
                <span className="flex-1 min-w-[8rem] text-sm font-medium break-words">{d.name}</span>
                <Chip tone={st.tone}>{st.word}</Chip>
              </button>
            )
          })}
        </div>
      )}
      {picked && <p className="text-sm text-muted-foreground" data-testid="reuse-note">{reuseSays(picked)}</p>}
    </div>
  )
}

/** The devices taken off a list, each with Bring back (a code it then shows links it again). */
export function RemovedDevices({ devices, onBringBack }) {
  if (!devices.length) return null
  const { one, many } = DEVICE_WORDS[devices[0].kind] || DEVICE_WORDS.terminal
  return (
    <Fold id={'taken-off-' + devices[0].kind} title={devices.length === 1 ? 'A ' + one + ' taken off' : devices.length + ' ' + many + ' taken off'} testid="removed-devices"
      says={devices.slice(0, 4).map(d => d.name).join(', ') + (devices.length > 4 ? ' and ' + (devices.length - 4) + ' more' : '')}>
      <p className="text-sm text-muted-foreground">One brought back keeps the name and settings it had. You need the code a device shows.</p>
      <div className="flex flex-wrap gap-2">
        {devices.map(d => <Btn key={d.id} onClick={() => onBringBack(d)} data-testid="bring-back" className="max-w-full"><RotateCcw className="w-4 h-4 shrink-0" /> <span className="truncate">Bring back {d.name}</span></Btn>)}
      </div>
    </Fold>
  )
}

/**
 * Put a device on a till, kitchen screen or kiosk already here: one that
 * isn't linked (new, disconnected), a replacement for a broken one, or one
 * taken off earlier (brought back). It keeps its name and settings; the
 * device it was on stops working.
 */
export function LinkDeviceModal({ venueId, setup, device, onClose }) {
  const api = useApi()
  const changed = useSetupChanged(venueId)
  const [code, setCode] = useState('')
  const link = useMutation({
    mutationFn: () => linkShownCode(api, venueId, device.kind, code, { device_id: device.id }),
    onSuccess: () => { changed(); onClose() },
  })
  const go = () => { if (codeReady(code) && !link.isPending) link.mutate() }
  return (
    <Modal title={(device.revoked_at ? 'Bring back ' : device.paired ? 'Replace the device ' : 'Link a device as ') + device.name + (device.paired && !device.revoked_at ? ' is on' : '')} onClose={onClose}
      footer={<WindowFoot label={device.revoked_at ? 'Bring it back' : device.paired ? 'Replace the device' : 'Link it'} busy={link.isPending} disabled={!codeReady(code)}
        onSave={go} onCancel={onClose} error={link.error} testid="link-device-submit" />}>
      <p className="text-sm">{reuseSays(device)}</p>
      <ReadOnlyFieldset disabled={link.isPending}>
        <ShownCodeField setup={setup} kind={device.kind} value={code} onChange={setCode} onEnter={go} autoFocus />
      </ReadOnlyFieldset>
    </Modal>
  )
}

/** The button that opens LinkDeviceModal. */
export function LinkDeviceButton({ device, onClick, disabled }) {
  return (
    <Btn onClick={onClick} disabled={disabled} title={(device.paired ? 'Replace the device ' + device.name + ' is on' : 'Link a device as ' + device.name)} data-testid="link-device">
      <Link2 className="w-4 h-4" /> {device.paired ? 'Replace the device' : 'Link a device'}
    </Btn>
  )
}

/** Take a device off, asked first. `text` says what else goes with it; onGone runs once it is off. */
export function TakeOff({ venueId, device, text, disabled, onGone }) {
  const api = useApi()
  const changed = useSetupChanged(venueId)
  const w = DEVICE_WORDS[device.kind]
  const remove = useMutation({
    mutationFn: () => api.delete(`/pos/devices/${device.id}`),
    onSuccess: () => { changed(); onGone() },
  })
  return (
    <AskFirst label="Take it off" title={'Take ' + device.name + ' off?'} yes="Yes, take it off" mutation={remove} disabled={disabled} testid="take-off"
      text={'The ' + w.on + ' stops being this ' + w.one + ' at once. ' + (text ? text + ' ' : '') + 'You can bring it back later with the same name and settings.'} />
  )
}

/** One line pointing at the installer app (installer.<domain>, or /install where everything shares one address). */
export function InstallerLine({ setup }) {
  const href = installerHref('/install') || '/install'
  const label = setup?.installer_url ? setup.installer_url.replace(/^https?:\/\//, '') : 'the installer'
  return (
    <p className="text-sm text-muted-foreground flex items-start gap-2">
      <Smartphone className="w-4 h-4 shrink-0 mt-1" />
      <span>At the venue with a phone? Open <a href={href} target="_blank" rel="noreferrer" className="font-medium text-primary underline break-all">{label}</a> on it and scan the QR code each device shows.</span>
    </p>
  )
}

/**
 * A till's or kiosk's own counter order numbers (migration 217): every device
 * numbers its own orders from its range, so two never give out the same
 * number, even offline. A device being added gets the next free block of a
 * hundred; afterwards it can be changed here. The API refuses a range another
 * device of the location uses.
 */
export function orderRangeOf(device) {
  const r = device?.settings?.order_numbers
  return { from: r?.from ?? null, to: r?.to ?? null }
}
export const orderRangeReady = r => Number.isInteger(r.from) && Number.isInteger(r.to) && r.from >= 1 && r.from <= r.to
export function OrderNumbersField({ setup, device, value, onChange }) {
  if (!device) {
    return <p className="text-sm text-muted-foreground" data-testid="order-numbers-new">It gets its own counter order numbers, the next free hundred, such as 100 to 199. You can change them afterwards.</p>
  }
  const clash = orderRangeReady(value) && setup.devices.find(d => d.id !== device.id && !d.revoked_at
    && (d.kind === 'terminal' || d.kind === 'kiosk') && d.settings?.order_numbers
    && d.settings.order_numbers.from <= value.to && value.from <= d.settings.order_numbers.to)
  const short = device.short_code || 'T1'
  return (
    <Field group label="Counter order numbers"
      hint={'Orders from this ' + (device.kind === 'kiosk' ? 'kiosk' : 'till') + ' count through these, then start again. Its checks are numbered ' + short + '-1, ' + short + '-2 and so on each day.'}
      error={!orderRangeReady(value) ? 'Type two numbers from 1 to 9999, the smaller one first.' : undefined}>
      <div className="flex items-center gap-2" data-testid="order-numbers">
        <NumberBox value={value.from} min={1} max={9999} onChange={v => onChange({ ...value, from: v })} ariaLabel="Order numbers from" />
        <span className="text-sm text-muted-foreground">to</span>
        <NumberBox value={value.to} min={1} max={9999} onChange={v => onChange({ ...value, to: v })} ariaLabel="Order numbers to" />
      </div>
      {clash && <span className="block text-sm text-red-700 mt-1" role="alert" data-testid="order-numbers-clash">{clash.name} uses {clash.settings.order_numbers.from} to {clash.settings.order_numbers.to}. Pick numbers no other till or kiosk here uses.</span>}
    </Field>
  )
}

// ── A till's settings ──────────────────────────────────

const formOf = device => {
  const s = device?.settings || {}
  return {
    name: device?.name || '',
    mode: s.mode || 'table',
    revenue_stream_id: s.revenue_stream_id || '',
    floor_area_id: s.floor_area_id || '',
    receipt_printer_id: s.receipt_printer_id || '',
    card_reader: s.card_reader || 'none',
    order_numbers: orderRangeOf(device),
    receipt_mode: RECEIPT_MODE_KEYS.includes(s.receipt_mode) ? s.receipt_mode : 'stream',
    order_prompt: ORDER_PROMPT_KEYS.includes(s.order_prompt) ? s.order_prompt : 'stream',
    till_layout: s.till_layout || 'venue',
    covers: s.covers || 'stream',
    courses: s.courses || 'stream',
    seats: s.seats || 'stream',
    counter_send: s.counter_send === true,
    unsent_at_pay: s.unsent_at_pay === 'send' ? 'send' : 'ask',
    tables: s.tables !== false,
    phone_tables: s.phone_tables === 'list' ? 'list' : 'tiles',
    swipe_left: s.swipe_left === 'fire' ? 'fire' : 'send',
    leave_unsent: s.leave_unsent === 'leave' ? 'leave' : 'ask',
    item_counts: s.item_counts === true,
    count_take_off: s.count_take_off === true,
  }
}

// What PATCH /pos/devices/:id and .../link take: the settings are replaced whole.
const bodyOf = (form, device) => ({
  name: form.name.trim(),
  settings: {
    mode: form.mode,
    revenue_stream_id: form.revenue_stream_id || null,
    floor_area_id: form.mode === 'table' ? (form.floor_area_id || null) : null,
    receipt_printer_id: form.receipt_printer_id || null,
    card_reader: form.card_reader,
    receipt_mode: form.receipt_mode,
    order_prompt: form.order_prompt,
    till_layout: form.till_layout,
    covers: form.covers,
    courses: form.courses,
    seats: form.seats,
    counter_send: form.counter_send,
    unsent_at_pay: form.unsent_at_pay,
    tables: form.tables,
    phone_tables: form.phone_tables,
    swipe_left: form.swipe_left,
    leave_unsent: form.leave_unsent,
    item_counts: form.item_counts,
    count_take_off: form.count_take_off,
    ...(device && orderRangeReady(form.order_numbers) ? { order_numbers: form.order_numbers } : {}),
  },
})

function NameField({ form, set, autoFocus }) {
  return (
    <Field label="Name" hint="Staff see it on the till, and it is in the reports.">
      <input className={inputCls} value={form.name} maxLength={60} onChange={e => set({ name: e.target.value })} placeholder="e.g. Front till, Bar" autoFocus={autoFocus} />
    </Field>
  )
}

function ModeField({ form, set }) {
  return (
    <Field group label="Staff use it for" hint={form.mode === 'counter'
      ? 'Counter orders only: no tables, tabs, guests, seats or courses. An order goes to the kitchen as it is paid.'
      : 'Tables and tabs only: no counter orders.'}>
      <Segmented value={form.mode} options={MODES} onChange={v => set({ mode: v })} testid="till-mode" />
    </Field>
  )
}

/** Every setting but the name and what it is for, in groups by what staff notice. */
function TillFields({ venueId, setup, device, form, set }) {
  const table = form.mode === 'table'
  const stream = streamFor(setup, form.revenue_stream_id)
  // The choice that follows the stream, with what the stream says now.
  const asStream = words => ({ value: 'stream', label: (stream ? 'As ' + stream.name : 'As the revenue stream') + ': ' + words })
  const pick = (key, options, testid, label) => (
    <Pick value={form[key]} onChange={v => set({ [key]: v })} options={options} label={label} className="w-full" data-testid={testid} />
  )
  const usual = layoutName(setup, setup.settings.till_layout_id)
  return (
    <>
      <Section title="What staff see">
        <Field label="Till layout" hint="Made on Till layouts. On a phone the till uses only a layout made for a phone.">
          {pick('till_layout', [
            { value: 'venue', label: 'As the venue: ' + usual },
            { value: 'standard', label: 'The standard screen' },
            ...(setup.till_layouts || []).map(l => ({ value: l.id, label: l.name + (l.phone ? ' (phone)' : '') })),
          ], 'till-layout', 'Till layout')}
        </Field>
        {table && (
          <Field group label="It opens on" hint={form.tables ? 'The floor with its tables, and tabs.' : 'Tabs and orders only. The page is called Orders.'}>
            <Segmented value={form.tables ? 'on' : 'off'} options={[{ value: 'on', label: 'Tables and tabs' }, { value: 'off', label: 'Only tabs' }]}
              onChange={v => set({ tables: v === 'on' })} testid="till-tables" />
          </Field>
        )}
        {table && form.tables && (
          <Field label="The part of the floor it shows first">
            <Pick value={form.floor_area_id} onChange={v => set({ floor_area_id: v })} className="w-full" label="The part of the floor it shows first"
              options={[{ value: '', label: 'The first one' }, ...setup.floor_areas.map(a => ({ value: a.id, label: a.name }))]} />
          </Field>
        )}
        <Check label="Show on each dish's button how many are on the order" checked={form.item_counts} onChange={v => set({ item_counts: v })} testid="till-item-counts" />
        {form.item_counts && (
          <Check className="pl-8" label="Take one off with a long press" checked={form.count_take_off} onChange={v => set({ count_take_off: v })} testid="till-count-take-off"
            hint="A long press on the dish's button takes one off the order. In a list it is a swipe to the left, as a long press there marks it sold out. If the kitchen already has it, the till asks why." />
        )}
      </Section>

      <Section title="Taking an order">
        <Field label="Asking for the order type, name and tent number">
          {pick('order_prompt', [asStream(promptWord(streamOrderPrompt(stream))), ...ORDER_PROMPTS], 'till-order-prompt', 'Asking for the order type, name and tent number')}
        </Field>
        {table && (
          <>
            <Field label="How many guests" hint="Asked as a table or a tab opens.">
              {pick('covers', [asStream(coversWord(stream?.covers)), ...COVERS_RULES], 'till-covers', 'How many guests')}
            </Field>
            <Field label="Seats" hint="A seat number on each dish, and the check by seat.">
              {pick('seats', [asStream(stream?.seats === false ? 'no seats' : 'seats'), { value: 'on', label: 'Use seats' }, { value: 'off', label: 'No seats' }], 'till-seats', 'Seats')}
            </Field>
            <Field label="Courses">
              {pick('courses', [asStream(stream?.courses === false ? 'no courses' : 'courses'), { value: 'on', label: 'Use courses' }, { value: 'off', label: 'No courses' }], 'till-courses', 'Courses')}
            </Field>
          </>
        )}
      </Section>

      <Section title="Sending to the kitchen">
        {table ? (
          <>
            <Field label="Paying with dishes the kitchen doesn't have yet" hint={form.unsent_at_pay === 'send'
              ? 'Paying sends them, and the courses that are waiting.'
              : 'The till says what the kitchen hasn\'t been told, and offers Send and pay or Pay without sending.'}>
              {pick('unsent_at_pay', [{ value: 'ask', label: 'Warn first' }, { value: 'send', label: 'Send them as it is paid' }], 'till-unsent-at-pay', 'Paying with dishes the kitchen doesn\'t have yet')}
            </Field>
            <Field label="Leaving an order with dishes the kitchen doesn't have yet" hint={form.leave_unsent === 'ask'
              ? 'The till asks: Send and leave, Leave without sending, or Stay on the order.'
              : 'The dishes wait on the order until someone sends them. Nobody is warned.'}>
              {pick('leave_unsent', [{ value: 'ask', label: 'Ask first (the usual)' }, { value: 'leave', label: 'Just leave' }], 'till-leave-unsent', 'Leaving an order with dishes the kitchen doesn\'t have yet')}
            </Field>
          </>
        ) : (
          <Check label="Let staff send an order before it is paid" checked={form.counter_send} onChange={v => set({ counter_send: v })}
            hint={form.counter_send ? 'The till has a Send button.' : 'Orders go to the kitchen as they are paid.'} />
        )}
      </Section>

      <Section title="Receipts and cards">
        <Field label="Receipt printer" hint="For its bills and receipts. With none, the till prints through its own browser.">
          <Pick value={form.receipt_printer_id} onChange={v => set({ receipt_printer_id: v })} className="w-full" label="Receipt printer"
            options={[{ value: '', label: 'None' }, ...setup.printers.filter(p => p.is_active || p.id === form.receipt_printer_id).map(p => ({ value: p.id, label: p.name + (p.is_active ? '' : ' (switched off)') }))]} />
        </Field>
        <Field label="A receipt when a check is paid" hint="A check moved to another revenue stream follows that one.">
          {pick('receipt_mode', [asStream(receiptWord(streamReceiptMode(stream))), ...RECEIPT_MODES], 'till-receipt-mode', 'A receipt when a check is paid')}
        </Field>
        <CardMachinePick venueId={venueId} value={form.card_reader} onChange={v => set({ card_reader: v })} />
      </Section>

      <Section title="Sales and order numbers">
        <Field label="Revenue stream" hint="Where its sales are counted, unless staff pick another on the check. It also decides the order types on the till.">
          <Pick value={form.revenue_stream_id} onChange={v => set({ revenue_stream_id: v })} className="w-full" label="Revenue stream"
            options={[{ value: '', label: 'The first one in the list' }, ...setup.revenue_streams.filter(r => r.is_active || r.id === form.revenue_stream_id).map(r => ({ value: r.id, label: r.name }))]} />
        </Field>
        <OrderNumbersField setup={setup} device={device} value={form.order_numbers} onChange={v => set({ order_numbers: v })} />
      </Section>

      {table && (
        <Section title="When the till is a phone">
          <Field group label="Tables show as" hint={form.phone_tables === 'list'
            ? 'Tables and tabs as rows. Swipe right to pay, left to send. A swipe left always asks first.'
            : 'Tables as tiles, tabs as a list.'}>
            <Segmented value={form.phone_tables} options={[{ value: 'tiles', label: 'Tiles' }, { value: 'list', label: 'Rows to swipe' }]}
              onChange={v => set({ phone_tables: v })} testid="till-phone-tables" />
          </Field>
          {form.phone_tables === 'list' && (
            <Field group label="A swipe left first" hint="Only matters when a check has both new dishes and a course waiting.">
              <Segmented value={form.swipe_left} options={[{ value: 'send', label: 'Sends what is new' }, { value: 'fire', label: 'Fires the course waiting' }]}
                onChange={v => set({ swipe_left: v })} testid="till-swipe-left" />
            </Field>
          )}
        </Section>
      )}
    </>
  )
}

function TillSettings({ venueId, setup, device, now, onReplace, onClose }) {
  const api = useApi()
  const changed = useSetupChanged(venueId)
  const [start] = useState(() => formOf(device))
  const [form, setForm] = useState(start)
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const dirty = JSON.stringify(form) !== JSON.stringify(start)
  const save = useMutation({
    mutationFn: () => api.patch(`/pos/devices/${device.id}`, bodyOf(form, device)),
    onSuccess: () => { changed(); onClose() },
  })
  useUnsavedWork(dirty && !save.isSuccess)
  const why = !form.name.trim() ? 'Give the till a name.' : !orderRangeReady(form.order_numbers) ? 'Put its counter order numbers right first, under Sales and order numbers.' : null
  const st = deviceNow(device, now)
  return (
    <Drawer title={start.name + ' settings'} onClose={onClose} wide dirty={dirty}
      footer={<WindowFoot label="Save changes" busy={save.isPending} disabled={!dirty || !!why} onSave={() => save.mutate()} onCancel={onClose} error={save.error} why={why} testid="device-save" />}>
      <ReadOnlyFieldset disabled={save.isPending} className="space-y-4">
        <Section title="The till">
          <NameField form={form} set={set} />
          <ModeField form={form} set={set} />
        </Section>
        <TillFields venueId={venueId} setup={setup} device={device} form={form} set={set} />
        <Section title="The tablet or PC it is on">
          <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone={st.tone}>{st.word}</Chip> {st.todo}</p>
          <div className="flex flex-wrap gap-2">
            <LinkDeviceButton device={device} onClick={onReplace} disabled={dirty} />
            <TakeOff venueId={venueId} device={device} disabled={dirty} onGone={onClose}
              text="If it has been offline, put it back on the internet first: sales it hasn't sent yet can't be sent afterwards." />
          </div>
          {dirty && <p className="text-sm text-muted-foreground">Save your changes first to replace the device or take it off.</p>}
          <Fold id="till-details" title="Technical details">
            <Facts rows={[
              ['Short name', device.short_code], ['Address', shortUrl(deviceUrl(setup, 'terminal'))], ['Last seen', cap(agoWords(device.last_seen_at, now))], ['App version', device.app_version], ['Browser', device.user_agent],
            ]} />
          </Fold>
        </Section>
      </ReadOnlyFieldset>
    </Drawer>
  )
}

// ── Add a till: the code, a name, linked; or a name now and the code later ───────────────

function AddTill({ venueId, setup, now, onSettings, onClose }) {
  const atVenue = useAtVenue(venueId)
  const api = useApi()
  const changed = useSetupChanged(venueId)
  const [step, setStep] = useState('code') // code | name | done, or later | added
  const [code, setCode] = useState('')
  const [reuseId, setReuseId] = useState(() => defaultReuse(setup, 'terminal'))
  const [form, setForm] = useState(() => formOf(null))
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const check = useMutation({
    mutationFn: async () => {
      const problem = codeProblem(await api.post('/installer/lookup', { code }), 'terminal')
      if (problem) throw new Error(problem)
    },
    onSuccess: () => setStep('name'),
  })
  const link = useMutation({
    mutationFn: () => linkShownCode(api, venueId, 'terminal', code, reuseId ? { device_id: reuseId } : bodyOf(form, null)),
    onSuccess: () => { changed(); setStep('done') },
  })
  const later = useMutation({
    mutationFn: () => addWaiting(api, venueId, 'terminal', bodyOf(form, null)),
    onSuccess: () => { changed(); setStep('added') },
  })
  const next = () => { if (codeReady(code) && !check.isPending) check.mutate() }

  if (step === 'added') {
    return <WaitingAdded device={later.data.device} onSettings={onSettings} onClose={onClose} onAnother={() => { later.reset(); setForm(f => ({ ...f, name: '' })); setStep('later') }} />
  }
  if (step === 'done') {
    const made = link.data?.device
    const device = setup.devices.find(d => d.id === made?.id) || made
    const st = deviceNow(device, now)
    return (
      <Modal title={device.name + ' is linked'} onClose={onClose} dirty={false} testid="till-linked"
        footer={<WindowFoot label="Done" onSave={onClose}><Btn onClick={() => onSettings(device.id)}>Its settings</Btn></WindowFoot>}>
        <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone={st.tone}>{st.word}</Chip> {st.tone === 'done' ? 'It is ready to use.' : 'The till opens on the device in a few seconds.'}</p>
        <p className="text-sm text-muted-foreground">Staff sign in with their PIN. You set those on <Link to="/pos/staff" className="font-medium text-primary underline">Till staff and PINs</Link>.</p>
      </Modal>
    )
  }
  const fields = (
    <>
      <NameField form={form} set={set} />
      <ModeField form={form} set={set} />
      <Fold id="till-add-more" title="Other settings" says="They can wait: change them any time in the till's settings.">
        <TillFields venueId={venueId} setup={setup} device={null} form={form} set={set} />
      </Fold>
    </>
  )
  if (step === 'later') {
    return (
      <Modal title={'Add a till' + atVenue} onClose={onClose} testid="device-later-window"
        footer={<WindowFoot testid="device-later-save" label="Add the till" busy={later.isPending} disabled={!form.name.trim()} onSave={() => later.mutate()} error={later.error}
          onCancel={() => { later.reset(); setStep('code') }} cancel="Back" />}>
        <p className="text-sm">{laterWords('terminal').waits}</p>
        <ReadOnlyFieldset disabled={later.isPending} className="space-y-4">{fields}</ReadOnlyFieldset>
      </Modal>
    )
  }
  const naming = step === 'name'
  return (
    <Modal title={'Add a till' + atVenue} onClose={onClose} testid="till-add-window"
      footer={(
        <WindowFoot testid={naming ? 'device-save' : 'till-code-next'} label={!naming ? 'Next: name it' : reuseId ? reuseLabel(setup, reuseId) : 'Link the till'}
          busy={check.isPending || link.isPending} disabled={naming ? !reuseId && !form.name.trim() : !codeReady(code)}
          onSave={naming ? () => link.mutate() : next} error={naming ? link.error : check.error}
          onCancel={naming ? () => { link.reset(); setStep('code') } : onClose} cancel={naming ? 'Back' : 'Cancel'} />
      )}>
      <ReadOnlyFieldset disabled={check.isPending || link.isPending} className="space-y-4">
        {!naming ? (
          <>
            <ShownCodeField setup={setup} kind="terminal" value={code} onChange={v => { setCode(v); check.reset() }} onEnter={next} autoFocus />
            <LinkLater kind="terminal" onClick={() => { check.reset(); setStep('later') }} />
          </>
        ) : (
          <>
            <ReusePick setup={setup} kind="terminal" value={reuseId} onChange={setReuseId} />
            {!reuseId && fields}
          </>
        )}
      </ReadOnlyFieldset>
    </Modal>
  )
}

/**
 * A till layout's name (Store tech → Till layouts, migration 228), or the
 * standard screen when none (or one deleted since) is set.
 */
export const layoutName = (setup, id) => (setup.till_layouts || []).find(l => l.id === id)?.name || 'The standard screen'

/**
 * Whether the till asks how many guests a table's check has (migration 231):
 * a revenue stream's covers, or a till's own.
 */
export const COVERS_RULES = [
  { value: 'off', label: 'Don\'t ask' },
  { value: 'ask', label: 'Ask, can be skipped' },
  { value: 'must', label: 'Must have' },
]
export const coversWord = v => (COVERS_RULES.find(m => m.value === (v || 'ask')) || COVERS_RULES[1]).label.toLowerCase()
/** The stream a till is in: its own, else the first active one (as the till does). */
const streamFor = (setup, id) => setup.revenue_streams.find(r => r.id === id) || setup.revenue_streams.find(r => r.is_active) || null

/**
 * What happens to the receipt when a check is paid (a revenue stream's
 * receipt_mode since migration 296, or a till's own).
 */
export const RECEIPT_MODES = [
  { value: 'ask', label: 'Ask each time' },
  { value: 'always', label: 'Always print' },
  { value: 'never', label: 'Don\'t print' },
]
export const receiptWord = v => (RECEIPT_MODES.find(m => m.value === v) || RECEIPT_MODES[0]).label.toLowerCase()

/**
 * How the till asks for a new order's order type, name and tent number (a
 * revenue stream's order_prompt since migration 296, or a till's own): both
 * take over the screen with the till's own keys.
 */
export const ORDER_PROMPTS = [
  { value: 'one', label: 'One screen' },
  { value: 'two', label: 'Two steps' },
]
export const promptWord = v => (ORDER_PROMPTS.find(m => m.value === v) || ORDER_PROMPTS[0]).label.toLowerCase()

/** The address a device of this kind opens (Store tech's device_urls). */
export const deviceUrl = (setup, kind) => setup.device_urls?.[kind] || setup.till_url
/** As someone types it. */
const shortUrl = url => String(url || '').replace(/^https?:\/\//, '').replace(/\/$/, '')

/** How a device stands, for a row that draws its own words: { text, tone: 'ok' | 'warn' }. deviceNow() has the Chip's. */
export function status(d) {
  const st = deviceNow(d)
  return { text: st.word + (st.todo ? '. ' + st.todo : ''), tone: st.tone === 'done' ? 'ok' : 'warn' }
}

/** A device in a list: its name, how it stands, `lines` about it, and its buttons. */
export function DeviceRow({ device, now, lines = [], children, testid }) {
  const st = deviceNow(device, now)
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3" data-testid={testid}>
      <div className="flex-1 min-w-[15rem]">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-base font-semibold break-words min-w-0">{device.name}</span> <Chip tone={st.tone}>{st.word}</Chip></p>
        {device.in_picture && <p className="text-sm text-muted-foreground">Used from the live restaurant in the office. It isn't one of the venue's own.</p>}
        {lines.map(l => <p key={l} className="text-sm text-muted-foreground">{l}</p>)}
        {st.todo && <p className="text-sm mt-1">{st.todo}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

function Tills({ venueId, setup: read, canManage }) {
  const { setup, now } = useLiveSetup(venueId, read)
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState(() => (canManage && params.get('till') ? { settings: params.get('till') } : null)) // { add } | { settings: id } | { replace: id }
  useEffect(() => { if (params.get('till')) setParams({}, { replace: true }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const { data: readers = [] } = useCardReaders(venueId)
  const machine = id => readers.find(r => r.id === id)?.name
  // Kitchen screens, kiosks and venue hubs have their own pages.
  const tills = setup.devices.filter(d => d.kind === 'terminal')
  const live = tills.filter(d => !d.revoked_at)
  const at = id => tills.find(d => d.id === id)
  const close = () => setOpen(null)
  const add = canManage && <Btn kind="main" onClick={() => setOpen({ add: true })} data-testid="till-add"><Plus className="w-4 h-4" /> Add a till</Btn>

  return (
    <TechPage says={devicesSentence(live, 'terminal', now)} tools={!!live.length && add}>
      {!live.length ? (
        <EmptyPage icon={MonitorSmartphone} title="No tills here yet"
          text="A till is a tablet or PC that takes orders and payments. It keeps working without the internet and catches up after.">{add}</EmptyPage>
      ) : (
        <div className="rounded-xl border bg-background divide-y overflow-hidden">
          {live.map(d => (
            <DeviceRow key={d.id} device={d} now={now} lines={tillLines(d, setup, machine(d.settings?.card_reader))} testid="till-row">
              {!d.in_picture && deviceNow(d, now).tone !== 'done' && <LinkDeviceButton device={d} onClick={() => setOpen({ replace: d.id })} />}
              <Btn onClick={() => setOpen({ settings: d.id })} title={'Settings for ' + d.name} data-testid="till-settings">Settings</Btn>
            </DeviceRow>
          ))}
        </div>
      )}
      <InstallerLine setup={setup} />
      <RemovedDevices devices={tills.filter(d => d.revoked_at)} onBringBack={d => setOpen({ replace: d.id })} />
      {open?.add && <AddTill venueId={venueId} setup={setup} now={now} onSettings={id => setOpen({ settings: id })} onClose={close} />}
      {at(open?.settings) && <TillSettings key={open.settings} venueId={venueId} setup={setup} device={at(open.settings)} now={now} onReplace={() => setOpen({ replace: open.settings })} onClose={close} />}
      {at(open?.replace) && <LinkDeviceModal venueId={venueId} setup={setup} device={at(open.replace)} onClose={close} />}
    </TechPage>
  )
}

// A venue at a time: what was open at one never shows at the next.
export default function TillsSection(props) {
  return <Tills key={props.venueId} {...props} />
}
