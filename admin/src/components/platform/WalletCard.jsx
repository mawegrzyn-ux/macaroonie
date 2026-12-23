// src/components/platform/WalletCard.jsx
//
// Platform page, Loyalty wallets tab (migration 211): Macaroonie's Apple
// Pass Type ID and Google Wallet issuer, which every group's loyalty cards
// use unless the group adds its own (Loyalty > Settings, Phone wallets).
// Saving checks the certificate / key / service account; nothing secret is
// sent back. GET/PUT/DELETE /api/loyalty/platform/wallet/:kind.

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { AppleWalletForm, GoogleWalletForm } from '@/components/loyalty/WalletForms'
import { Ask, Btn, Chip, ErrorNote, Modal, Section } from '@/components/kit'
import { Spinner } from './parts'
import { dayWords } from './platformWords'

const KINDS = [
  { key: 'apple', label: 'Apple Wallet', Form: AppleWalletForm },
  { key: 'google', label: 'Google Wallet', Form: GoogleWalletForm },
]

export default function WalletCard() {
  const api = useApi()
  const { data, isLoading, error } = useQuery({ queryKey: ['loyalty-platform-wallet'], queryFn: () => api.get('/loyalty/platform/wallet') })
  return (
    <Section title="Loyalty cards in phone wallets" bodyClass="px-4 py-0 space-y-0 divide-y"
      hint="Every restaurant group's loyalty cards are signed with these accounts, and shown in the group's own colours and name. A group that adds an account of its own (Loyalty, Settings, Phone wallets) uses that one.">
      {isLoading && <div className="py-4"><Spinner /></div>}
      {error && <div className="py-4"><ErrorNote error={error} /></div>}
      {data && KINDS.map(k => <WalletKind key={k.key} kind={k} status={data[k.key]} />)}
    </Section>
  )
}

function WalletKind({ kind, status }) {
  const api = useApi()
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState(false)
  const changed = () => { qc.invalidateQueries({ queryKey: ['loyalty-platform-wallet'] }); qc.invalidateQueries({ queryKey: ['loyalty'] }) }
  const save = useMutation({
    mutationFn: body => api.put('/loyalty/platform/wallet/' + kind.key, body),
    onSuccess: () => { setEditing(false); changed() },
  })
  const remove = useMutation({
    mutationFn: () => api.delete('/loyalty/platform/wallet/' + kind.key),
    onSuccess: () => { setAsking(false); changed() },
  })
  const { Form } = kind
  return (
    <div className="py-4 space-y-3" data-testid={'platform-wallet-' + kind.key}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[14rem]">
          <h3 className="text-base font-semibold flex flex-wrap items-center gap-2">{kind.label} <Chip tone={status?.set ? 'done' : 'plain'}>{status?.set ? 'Set up' : 'Not set up'}</Chip></h3>
          {status?.set && (
            <p className="text-sm text-muted-foreground break-words">
              {[status.hint, status.valid_to && 'certificate runs until ' + dayWords(status.valid_to), status.updated_at && 'saved ' + dayWords(status.updated_at)].filter(Boolean).join(', ')}
            </p>
          )}
        </div>
        <Btn onClick={() => { save.reset(); setEditing(true) }} data-testid={'platform-wallet-' + kind.key + '-edit'}>{status?.set ? 'Replace' : 'Add the account'}</Btn>
        {status?.set && !asking && <Btn onClick={() => { remove.reset(); setAsking(true) }} aria-label={'Remove ' + kind.label}>Remove</Btn>}
      </div>
      {asking && (
        <Ask title={'Remove the ' + kind.label + ' account?'} text="Groups without an account of their own lose the button that adds a card to the wallet, until there is one here again." yes="Yes, remove it" no="Keep it"
          busy={remove.isPending} error={remove.error} onYes={() => remove.mutate()} onNo={() => setAsking(false)} />
      )}
      {editing && (
        <Modal title={kind.label + ' account'} onClose={() => setEditing(false)} footer={<Btn onClick={() => setEditing(false)}>Cancel</Btn>}>
          <Form onSave={body => save.mutate(body)} saving={save.isPending} error={save.error} testPrefix={'platform-wallet-' + kind.key} />
        </Modal>
      )}
    </div>
  )
}
