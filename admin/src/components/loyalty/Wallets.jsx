// Loyalty > Settings > Phone wallets: whose Apple and Google accounts sign
// the members' cards, Macaroonie's or the group's own (WalletForms.jsx).
// Each saves on its own: the account is checked before it is kept.

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Ask, Btn, Chip, ErrorNote, Modal, Note, Section } from '@/components/kit'
import { AppleWalletForm, GoogleWalletForm } from './WalletForms'

export function Wallets({ data, canManage }) {
  const f = data.programme.settings.features
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Members can add their card to Apple Wallet or Google Wallet, and what they have on it updates by itself. The cards
        use Macaroonie&apos;s accounts unless you add your own.
      </p>
      {!canManage && <Note tone="info">Owners and admins who can change loyalty can change these.</Note>}
      <WalletSide kind="apple" label="Apple Wallet" on={f.wallet_apple} status={data.wallet.apple} canManage={canManage} Form={AppleWalletForm} />
      <WalletSide kind="google" label="Google Wallet" on={f.wallet_google} status={data.wallet.google} canManage={canManage} Form={GoogleWalletForm} />
    </div>
  )
}

function WalletSide({ kind, label, on, status, canManage, Form }) {
  const api = useApi()
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState(false)
  const save = useMutation({
    mutationFn: body => api.put('/loyalty/wallet/' + kind, body),
    onSuccess: () => { setEditing(false); setAsking(false); qc.invalidateQueries({ queryKey: ['loyalty'] }) },
  })
  const own = status.source === 'own'
  const where = own ? 'Your own account: ' + status.own.hint
    : status.source === 'platform' ? "Macaroonie's account, in your colours and name."
    : "No account yet: Macaroonie hasn't set this wallet up. Add your own to offer it now."
  const shut = () => { setEditing(false); save.reset() }
  return (
    <Section title={label} testid={'loy-wallet-' + kind} actions={<Chip tone={on ? 'done' : 'plain'}>{on ? 'On' : 'Off'}</Chip>}>
      <p className="text-sm" data-testid={'loy-wallet-' + kind + '-source'}>{where}</p>
      {!on && <p className="text-sm text-muted-foreground">Guests don&apos;t see it until you switch it on in The programme.</p>}
      {canManage && !asking && (
        <div className="flex flex-wrap gap-2">
          <Btn onClick={() => { save.reset(); setEditing(true) }} data-testid={'loy-wallet-' + kind + '-own'}>{own ? 'Replace our account' : 'Use our own account'}</Btn>
          {own && <Btn onClick={() => { save.reset(); setAsking(true) }}>{status.platform ? "Go back to Macaroonie's" : 'Stop using ours'}</Btn>}
        </div>
      )}
      {asking && (
        <Ask title={status.platform ? "Go back to Macaroonie's account?" : 'Stop using your own account?'}
          text={'Cards already in wallets keep working until they next update. ' + (status.platform ? "New cards use Macaroonie's account." : 'New cards can\'t be added to ' + label + '.')}
          yes={status.platform ? 'Yes, go back' : 'Yes, stop using it'} no="Keep ours" onYes={() => save.mutate({ own: false })} onNo={() => setAsking(false)}
          busy={save.isPending} error={save.error} testid={'loy-wallet-' + kind + '-back'} />
      )}
      {editing && (
        <Modal title={'Your own ' + label + ' account'} onClose={shut}>
          <Form onSave={body => save.mutate(body)} saving={save.isPending} error={save.error?.message} testPrefix={'loy-wallet-' + kind} />
        </Modal>
      )}
      {!editing && !asking && <ErrorNote error={save.error} />}
    </Section>
  )
}
