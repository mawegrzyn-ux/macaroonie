// Loyalty > Members > one member: what they have, the two things staff come
// to do (put their points right, give them a reward), what they hold, their
// history, and their details. Each change is a window or a question of its
// own that says what happens.
//
// Someone with an account only (made for gift vouchers, migration 325) isn't
// in the programme: they are joined here once they agree in person.

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Download, Gift, Pencil, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, Check, ConfirmDelete, ErrorNote, Field, Modal, Note, Pick, Section, Segmented, inputCls } from '@/components/kit'
import { formatMemberNo, signupWords } from '@shared/loyalty.js'
import { JOINED_WORDS, capital, dayWords, heldLine, ledgerLine, lostAnswer, pounds, usedLine } from '@shared/loyaltyWords.js'
import { StateChip } from './Members'
import { ReadToThem, Spinner, WholeNumber } from './parts'

export function MemberPage({ id, onBack, perm, data: programmeData }) {
  const api = useApi()
  const qc = useQueryClient()
  const [doing, setDoing] = useState(null)   // 'points' | 'reward' | 'details'
  const { data, isLoading, error } = useQuery({ queryKey: ['loyalty', 'member', id], queryFn: () => api.get('/loyalty/members/' + id) })
  const refresh = () => qc.invalidateQueries({ queryKey: ['loyalty'] })
  const label = programmeData.programme.settings.points.label
  const back = <Btn onClick={onBack}><ArrowLeft className="w-4 h-4" /> All members</Btn>
  if (isLoading) return <div className="space-y-3">{back}<Spinner /></div>
  if (error) return <div className="space-y-3">{back}<ErrorNote error={error} /></div>
  const m = data.member
  const erased = m.status === 'erased'
  const canChange = perm.canManage && !erased
  const inIt = !erased && data.summary && !data.summary.account_only
  const done = () => { setDoing(null); refresh() }
  const facts = [
    [label, capital(label), m.points.toLocaleString('en-GB')],
    ['visits', 'Visits', m.visits], ['spent', 'Spent', pounds(m.spend_pence)], ['joined', 'Joined', m.in_programme ? dayWords(m.loyalty_joined_at) : 'Not yet'],
  ]
  return (
    <div className="space-y-4" data-testid="loy-member-detail">
      <div className="flex flex-wrap items-center gap-3">
        {back}
        <div className="flex-1 min-w-[12rem]">
          <h2 className="text-lg font-extrabold break-words flex flex-wrap items-center gap-2">{m.name || 'Erased member'} <StateChip m={m} /></h2>
          <p className="text-sm text-muted-foreground tabular-nums">Member {formatMemberNo(m.member_no)}</p>
        </div>
        {canChange && inIt && (
          <>
            <Btn onClick={() => setDoing('reward')} disabled={!programmeData.rewards.some(r => r.is_active)} data-testid="loy-give-open"><Gift className="w-4 h-4" /> Give a reward</Btn>
            <Btn kind="main" onClick={() => setDoing('points')} data-testid="loy-adjust-open">Add or take off {label}</Btn>
          </>
        )}
      </div>
      {erased && <Note tone="info">Erased on {dayWords(m.erased_at)}: their details are gone. What they bought stays in the figures without their name.</Note>}
      {m.status === 'closed' && <Note>Their membership is closed: the card doesn&apos;t work anywhere. Their {label} are kept for if you open it again.</Note>}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {facts.map(([key, words, v]) => (
          <div key={key} className="rounded-xl bg-muted p-4">
            <p className="text-lg font-extrabold tabular-nums leading-tight" data-testid={'loy-m-' + key.toLowerCase()}>{v}</p>
            <p className="text-sm text-muted-foreground mt-1">{words}</p>
          </div>
        ))}
      </div>
      {!erased && !m.in_programme && m.status === 'active' && (
        <JoinProgramme m={m} on={programmeData.programme.enabled} name={programmeData.programme.settings.name} label={label} canChange={canChange} words={signupWords(programmeData.programme.settings, programmeData.names).terms_text} onDone={refresh} />
      )}
      {inIt && <Held m={m} rows={data.rewards} canChange={canChange} onDone={refresh} />}
      {!erased && data.summary?.stamps?.length > 0 && (
        <Section title="Stamp cards">
          {data.summary.stamps.map(s => (
            <div key={s.card_id} className="space-y-1">
              <p className="flex items-center justify-between gap-3 text-sm"><span className="font-medium">{s.name}</span><span className="tabular-nums">{s.count} of {s.needed} stamps</span></p>
              <div className="h-2 rounded-full bg-muted-foreground/20 overflow-hidden"><div className="h-full bg-foreground" style={{ width: Math.min(100, (s.count / s.needed) * 100) + '%' }} /></div>
            </div>
          ))}
        </Section>
      )}
      <Used m={m} rows={data.redemptions} label={label} canChange={canChange} onDone={refresh} />
      <History rows={data.ledger} label={label} />
      {!erased && <Details m={m} canChange={canChange} onEdit={() => setDoing('details')} onSaved={refresh} />}
      {perm.canManage && <Privacy m={m} isOwnerOrAdmin={perm.isOwnerOrAdmin} onDone={refresh} />}
      {doing === 'points' && <ChangePoints m={m} label={label} onClose={() => setDoing(null)} onDone={done} onFailed={refresh} />}
      {doing === 'reward' && <GiveReward m={m} rewards={programmeData.rewards} held={data.rewards} onClose={() => setDoing(null)} onDone={done} onFailed={refresh} />}
      {doing === 'details' && <EditDetails m={m} onClose={() => setDoing(null)} onDone={done} />}
    </div>
  )
}

// An account only (gift vouchers) joins the programme: staff confirm the
// guest agreed to its words in person (two steps, the words recorded).
function JoinProgramme({ m, on, name, label, canChange, words, onDone }) {
  const api = useApi()
  const [agreed, setAgreed] = useState(false)
  const [asking, setAsking] = useState(false)
  const join = useMutation({ mutationFn: () => api.post('/loyalty/members/' + m.id + '/join-loyalty', { agreed: true }), onSuccess: onDone })
  return (
    <Section title="They have an account only" testid="loy-member-join">
      <p className="text-sm">
        {m.name} made an account for gift vouchers but isn&apos;t in {name}: nothing they buy earns {label} or stamps, and they have no card.
      </p>
      {m.points > 0 && (
        <p className="text-sm" data-testid="loy-m-points-kept">
          They keep the {m.points.toLocaleString('en-GB')} {label} of a membership closed before, for when they join again.
        </p>
      )}
      {!on ? <p className="text-sm text-muted-foreground">Loyalty is off. Once it is on, they are asked to join when they sign in, and you can join them here.</p>
        : canChange && (!asking ? (
          <Btn kind="main" onClick={() => setAsking(true)} data-testid="loy-m-join">Join {name}</Btn>
        ) : (
          <div className="space-y-3">
            <ReadToThem words={words} />
            <Check checked={agreed} onChange={setAgreed} testid="loy-m-join-agreed" label="The guest agreed to join" />
            <div className="flex flex-wrap gap-2">
              <Btn kind="main" busy={join.isPending} disabled={!agreed} onClick={() => join.mutate()} data-testid="loy-m-join-yes">Yes, join them</Btn>
              <Btn onClick={() => { setAsking(false); setAgreed(false) }}>Cancel</Btn>
            </div>
          </div>
        ))}
      <ErrorNote error={join.error} />
    </Section>
  )
}

// onFailed reads them again: it may have been done and only the answer lost.
function ChangePoints({ m, label, onClose, onDone, onFailed }) {
  const api = useApi()
  const [way, setWay] = useState('add')
  const [n, setN] = useState(null)
  const [note, setNote] = useState('')
  const adjust = useMutation({
    mutationFn: () => api.post('/loyalty/members/' + m.id + '/adjust', { points: way === 'add' ? n : -n, note: note.trim() }),
    onSuccess: onDone,
    onError: onFailed,
  })
  return (
    <Modal title={'Add or take off ' + label} onClose={onClose} dirty={n != null || !!note.trim()} footer={(
      <>
        <Btn kind="main" busy={adjust.isPending} disabled={!n || !note.trim()} onClick={() => adjust.mutate()} data-testid="loy-adjust-save">
          {way === 'add' ? 'Add' : 'Take off'} {n ? n.toLocaleString('en-GB') + ' ' : ''}{label}
        </Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {n && !note.trim() ? <span className="text-sm text-amber-800">Say why first.</span> : null}
      </>
    )}>
      <p className="text-sm">{m.name} has <strong>{m.points.toLocaleString('en-GB')} {label}</strong> now.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={way} label="Add or take off" options={[{ value: 'add', label: 'Add' }, { value: 'take', label: 'Take off' }]} onChange={setWay} />
        <WholeNumber value={n} min={1} max={1000000} allowEmpty onChange={setN} placeholder="0" aria-label={'How many ' + label} data-testid="loy-adjust-n" />
        <span className="text-sm">{label}</span>
      </div>
      <Field label="Why (needed)" hint="Kept in their history."><input value={note} onChange={e => setNote(e.target.value)} className={inputCls} placeholder="e.g. Missed points on 12 Oct" data-testid="loy-adjust-note" /></Field>
      <ErrorNote error={lostAnswer(adjust.error) ? 'No answer came back, so it may have been done. Look at what they have now, above, before you try again.' : adjust.error} />
    </Modal>
  )
}

function GiveReward({ m, rewards, held, onClose, onDone, onFailed }) {
  const api = useApi()
  const [rewardId, setRewardId] = useState('')
  const [note, setNote] = useState('')
  const has = held.filter(r => r.status === 'available' || r.status === 'reserved')
  const give = useMutation({
    mutationFn: () => api.post('/loyalty/members/' + m.id + '/rewards', { reward_id: rewardId, note: note.trim() || null }),
    onSuccess: onDone,
    onError: onFailed,
  })
  return (
    <Modal title={'Give ' + (m.name || 'them') + ' a reward'} onClose={onClose} dirty={!!rewardId || !!note.trim()} footer={(
      <>
        <Btn kind="main" busy={give.isPending} disabled={!rewardId} onClick={() => give.mutate()} data-testid="loy-give-save">Give it</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>
    )}>
      <p className="text-sm text-muted-foreground">It costs them nothing and is on their card at once.</p>
      {has.length > 0 && <p className="text-sm">They hold now: {has.map(r => r.name).join(', ')}.</p>}
      <Field label="Reward">
        <Pick label="Reward" value={rewardId} onChange={setRewardId} className="w-full" data-testid="loy-give-reward"
          options={[{ value: '', label: 'Pick a reward' }, ...rewards.filter(r => r.is_active).map(r => ({ value: r.id, label: r.name }))]} />
      </Field>
      <Field label="Why (optional)" hint="Kept with the reward."><input value={note} onChange={e => setNote(e.target.value)} className={inputCls} placeholder="e.g. Sorry for the wait" /></Field>
      <ErrorNote error={lostAnswer(give.error) ? 'No answer came back, so it may have been done. Look at what they hold now, above, before you try again.' : give.error} />
    </Modal>
  )
}

function Held({ m, rows, canChange, onDone }) {
  const api = useApi()
  const takeBack = useMutation({ mutationFn: rid => api.delete('/loyalty/members/' + m.id + '/rewards/' + rid), onSuccess: onDone })
  const held = rows.filter(r => r.status === 'available' || r.status === 'reserved')
  return (
    <Section title="Rewards they hold" testid="loy-member-rewards">
      {!held.length ? <p className="text-sm text-muted-foreground">None right now.</p> : (
        <ul className="divide-y">
          {held.map(r => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-2 first:pt-0 last:pb-0">
              <span className="flex-1 min-w-[12rem]">
                <span className="block text-sm font-semibold">{r.name}</span>
                <span className="block text-sm text-muted-foreground">{heldLine(r)}</span>
              </span>
              {canChange && r.status === 'available' && <ConfirmDelete text="Take it back" label={'Take back ' + r.name} confirmLabel="Yes, take it back" message="It goes from their card." onConfirm={() => takeBack.mutate(r.id)} disabled={takeBack.isPending} />}
            </li>
          ))}
        </ul>
      )}
      <ErrorNote error={takeBack.error} />
    </Section>
  )
}

function Used({ m, rows, label, canChange, onDone }) {
  const api = useApi()
  const [asking, setAsking] = useState(null)   // the redemption's id
  const release = useMutation({
    mutationFn: rid => api.post('/loyalty/members/' + m.id + '/redemptions/' + rid + '/release', {}),
    onSuccess: () => { setAsking(null); onDone() },
  })
  if (!rows.length) return null
  return (
    <Section title="Rewards used" testid="loy-redemptions">
      <ul className="divide-y">
        {rows.map(r => (
          <li key={r.id} className="py-2 first:pt-0 last:pb-0 space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex-1 min-w-[12rem]">
                <span className="block text-sm font-semibold">{r.name}{r.discount_pence ? ', ' + pounds(r.discount_pence) + ' off' : ''}</span>
                <span className="block text-sm text-muted-foreground">{usedLine(r, label)}</span>
              </span>
              {canChange && r.status === 'reserved' && asking !== r.id && (
                <Btn onClick={() => { release.reset(); setAsking(r.id) }} data-testid={'loy-release-' + r.id}><Undo2 className="w-4 h-4" /> Put it back</Btn>
              )}
            </div>
            {asking === r.id && (
              <Ask title="Put this reward back?" text={'For one taken out on a till or a kiosk and never used. They get ' + (r.points ? 'their ' + label : 'the reward') + ' back.'}
                yes="Yes, put it back" onYes={() => release.mutate(r.id)} onNo={() => setAsking(null)} busy={release.isPending} danger={false} error={release.error} testid="loy-release" />
            )}
          </li>
        ))}
      </ul>
    </Section>
  )
}

function History({ rows, label }) {
  return (
    <Section title="History" testid="loy-ledger">
      {!rows.length ? <p className="text-sm text-muted-foreground">Nothing yet.</p> : (
        <ul className="divide-y">
          {rows.map(l => {
            const line = ledgerLine(l)
            return (
              <li key={l.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0 text-sm">
                <span className="flex-1 min-w-0">
                  <span className="block font-medium">{line.what}</span>
                  <span className="block text-muted-foreground break-words">{line.where}</span>
                </span>
                {line.change && <span className={cn('shrink-0 font-semibold tabular-nums', l.points < 0 && 'text-red-700')}>{line.change} {label}</span>}
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}

// ── Details ─────────────────────────────────────────────────────────────────

const Fact = ({ label, children, testid }) => (
  <div className="flex flex-wrap gap-x-4 text-sm" data-testid={testid}>
    <dt className="w-32 shrink-0 text-muted-foreground">{label}</dt>
    <dd className="flex-1 min-w-[10rem] break-words">{children}</dd>
  </div>
)

function Details({ m, canChange, onEdit, onSaved }) {
  const api = useApi()
  const [asking, setAsking] = useState(null)   // 'newsletter' | 'close'
  const patch = useMutation({ mutationFn: body => api.patch('/loyalty/members/' + m.id, body), onSuccess: () => { setAsking(null); onSaved() } })
  const ask = what => { patch.reset(); setAsking(what) }
  const agreed = m.consent || {}
  return (
    <Section title="Their details" testid="loy-member-profile"
      actions={canChange && <Btn onClick={onEdit} data-testid="loy-m-edit"><Pencil className="w-4 h-4" /> Change their details</Btn>}>
      <dl className="space-y-2">
        <Fact label="Email">{m.email || 'None'}</Fact>
        <Fact label="Phone">{m.phone || 'None'}</Fact>
        {m.tags?.length > 0 && <Fact label="Tags">{m.tags.join(', ')}</Fact>}
        {m.notes && <Fact label="Staff notes"><span className="whitespace-pre-wrap">{m.notes}</span></Fact>}
        <Fact label="Newsletter">{m.marketing_opt_in ? 'Yes' + (agreed.marketing?.at ? ', since ' + dayWords(agreed.marketing.at) : '') : 'No'}</Fact>
        <Fact label={m.in_programme ? 'Joined' : 'Made an account'}>
          {[dayWords(m.joined_at, true), JOINED_WORDS[m.joined_channel]].filter(Boolean).join(', ')}{agreed.account?.at ? '. Agreed to the account words on ' + dayWords(agreed.account.at) : ''}
        </Fact>
        {m.in_programme && (
          <Fact label="In the programme" testid="loy-m-in-programme">Since {dayWords(m.loyalty_joined_at, true)}{agreed.terms?.at ? '. Agreed to join on ' + dayWords(agreed.terms.at) : ''}</Fact>
        )}
        {(m.apple_saved_at || m.google_saved_at) && <Fact label="Phone wallet">{[m.apple_saved_at && 'Apple Wallet', m.google_saved_at && 'Google Wallet'].filter(Boolean).join(' and ')}</Fact>}
      </dl>
      {canChange && !asking && (
        <div className="flex flex-wrap gap-2">
          {m.marketing_opt_in && <Btn onClick={() => ask('newsletter')} data-testid="loy-m-unsub">Take off the newsletter</Btn>}
          {m.status === 'active'
            ? <Btn onClick={() => ask('close')} data-testid="loy-m-close">Close membership</Btn>
            : <Btn busy={patch.isPending} onClick={() => patch.mutate({ status: 'active' })} data-testid="loy-m-reopen">Open the membership again</Btn>}
        </div>
      )}
      {asking === 'newsletter' && (
        <Ask title={'Take ' + (m.name || 'them') + ' off the newsletter?'} text="Only they can ask for it again." yes="Yes, take them off" danger={false}
          onYes={() => patch.mutate({ marketing_opt_in: false })} onNo={() => setAsking(null)} busy={patch.isPending} error={patch.error} testid="loy-m-unsub" />
      )}
      {asking === 'close' && (
        <Ask title={'Close ' + (m.name ? m.name + '\'s' : 'this') + ' membership?'} text="The card stops working everywhere and they are signed out. What they have is kept if you open it again."
          yes="Yes, close it" onYes={() => patch.mutate({ status: 'closed' })} onNo={() => setAsking(null)} busy={patch.isPending} error={patch.error} testid="loy-m-close" />
      )}
      {!asking && <ErrorNote error={patch.error} />}
    </Section>
  )
}

function EditDetails({ m, onClose, onDone }) {
  const api = useApi()
  const [start] = useState(() => ({ name: m.name || '', email: m.email || '', phone: m.phone || '', notes: m.notes || '', tags: (m.tags || []).join(', ') }))
  const [f, setF] = useState(start)
  const set = patch => setF(x => ({ ...x, ...patch }))
  const dirty = JSON.stringify(f) !== JSON.stringify(start)
  const save = useMutation({
    mutationFn: () => api.patch('/loyalty/members/' + m.id, {
      name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim() || null, notes: f.notes.trim() || null,
      tags: f.tags.split(',').map(t => t.trim()).filter(Boolean).slice(0, 20),
    }),
    onSuccess: onDone,
  })
  return (
    <Modal title="Their details" onClose={onClose} dirty={dirty} footer={(
      <>
        {/* A refusal shows by the button: the form can be scrolled away from it. */}
        {save.error && <div className="w-full"><ErrorNote error={save.error} /></div>}
        <Btn kind="main" busy={save.isPending} disabled={!dirty || !f.name.trim()} onClick={() => save.mutate()} data-testid="loy-m-save">Save changes</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>
    )}>
      <Field label="Name"><input value={f.name} onChange={e => set({ name: e.target.value })} className={inputCls} data-testid="loy-m-name" /></Field>
      <Field label="Email"><input type="email" value={f.email} onChange={e => set({ email: e.target.value })} className={inputCls} /></Field>
      <Field label="Phone"><input type="tel" inputMode="tel" value={f.phone} onChange={e => set({ phone: e.target.value })} className={inputCls} /></Field>
      <Field label="Tags" hint="A comma between tags, e.g. regular, vip"><input value={f.tags} onChange={e => set({ tags: e.target.value })} className={inputCls} data-testid="loy-m-tags" /></Field>
      <Field label="Notes, for staff only"><textarea value={f.notes} rows={3} onChange={e => set({ notes: e.target.value })} className={cn(inputCls, 'h-auto py-2')} /></Field>
    </Modal>
  )
}

function Privacy({ m, isOwnerOrAdmin, onDone }) {
  const api = useApi()
  const [asking, setAsking] = useState(false)
  const [erasing, setErasing] = useState(false)
  const [typed, setTyped] = useState('')
  const exportData = useMutation({ mutationFn: () => api.download('/loyalty/members/' + m.id + '/export', 'loyalty-member-' + m.member_no + '.json') })
  const card = useMutation({ mutationFn: () => api.post('/loyalty/members/' + m.id + '/new-card', {}), onSuccess: () => { setAsking(false); onDone() } })
  const erase = useMutation({ mutationFn: () => api.post('/loyalty/members/' + m.id + '/erase', { confirm: typed }), onSuccess: () => { setErasing(false); setTyped(''); onDone() } })
  const shut = () => { setErasing(false); setTyped(''); erase.reset() }
  return (
    <Section title="Their card and their data" hint="Members can also download their data and delete their account themselves, in the web app." testid="loy-privacy">
      <div className="flex flex-wrap gap-2">
        {m.status === 'active' && !asking && <Btn onClick={() => { card.reset(); setAsking(true) }} data-testid="loy-new-card">New card code</Btn>}
        <Btn busy={exportData.isPending} onClick={() => exportData.mutate()} data-testid="loy-export"><Download className="w-4 h-4" /> Download their data</Btn>
        {m.status !== 'erased' && isOwnerOrAdmin && <Btn className="text-destructive" onClick={() => setErasing(true)} data-testid="loy-erase">Erase this member</Btn>}
      </div>
      {asking && (
        <Ask title="Give them a new card code?" text="For a lost phone, or a card someone else saw. The old QR code and wallet cards stop working, and they see the new one when they sign in."
          yes="Yes, a new card code" onYes={() => card.mutate()} onNo={() => setAsking(false)} busy={card.isPending} error={card.error} testid="loy-new-card" />
      )}
      {card.isSuccess && !asking && <Note tone="done">They have a new card code. The old one no longer works.</Note>}
      <ErrorNote error={exportData.error} />
      {erasing && (
        <Modal title={'Erase ' + (m.name || 'this member') + '?'} onClose={shut} dirty={false} footer={(
          <>
            <Btn kind="danger" busy={erase.isPending} disabled={typed !== 'ERASE'} onClick={() => erase.mutate()} data-testid="loy-erase-go">Erase them for good</Btn>
            <Btn onClick={shut}>Cancel</Btn>
          </>
        )}>
          <p className="text-sm">This removes their name, email, phone, notes, card and sign-ins for good, and cancels their points and rewards. It can&apos;t be undone. Their past orders stay in the figures without their name.</p>
          <Field label="Type ERASE to confirm"><input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" className={inputCls} data-testid="loy-erase-text" /></Field>
          <ErrorNote error={erase.error} />
        </Modal>
      )}
    </Section>
  )
}
