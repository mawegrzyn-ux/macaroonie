// src/components/loyalty/WalletForms.jsx
//
// The Apple Wallet and Google Wallet account forms (migration 211): used by
// the Platform page (Macaroonie's accounts, PUT /api/loyalty/platform/wallet/
// :kind) and by Loyalty > Settings, Phone wallets (a tenant's own, PUT
// /api/loyalty/wallet/:kind). The API checks the certificate, key and service account before
// saving and never sends any of them back: the forms always start empty.

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { Btn, ErrorNote, Field, btnCls, inputCls } from '@/components/kit'

/** Reads a file the person picks into the box beside it (a .pem or .json). */
function FileText({ label, value, onChange, accept, placeholder, testId }) {
  return (
    <Field label={label} group>
      <textarea value={value} rows={3} onChange={e => onChange(e.target.value)} placeholder={placeholder} spellCheck={false} aria-label={label}
        className={cn(inputCls, 'h-auto py-2 font-mono')} data-testid={testId} />
      <span className={cn(btnCls('plain'), 'relative mt-2 cursor-pointer')}>
        Choose the file
        <input type="file" accept={accept} aria-label={'Choose the file: ' + label} className="absolute inset-0 opacity-0 cursor-pointer"
          onChange={async e => { const f = e.target.files?.[0]; if (f) onChange(await f.text()); e.target.value = '' }} />
      </span>
    </Field>
  )
}

export function AppleWalletForm({ onSave, saving, error, testPrefix = 'wallet-apple' }) {
  const [f, setF] = useState({ pass_type_id: '', team_id: '', cert_pem: '', key_pem: '', wwdr_pem: '' })
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const ready = f.pass_type_id.trim() && f.team_id.trim() && f.cert_pem.trim() && f.key_pem.trim() && f.wwdr_pem.trim()
  return (
    <form className="space-y-4" autoComplete="off" onSubmit={e => { e.preventDefault(); if (ready) onSave(f) }}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Pass Type ID">
          <input value={f.pass_type_id} onChange={e => set('pass_type_id', e.target.value)} placeholder="pass.com.example.loyalty"
            className={inputCls} data-testid={testPrefix + '-pass-type'} />
        </Field>
        <Field label="Team ID">
          <input value={f.team_id} onChange={e => set('team_id', e.target.value.toUpperCase())} placeholder="10 letters and digits"
            className={inputCls} data-testid={testPrefix + '-team'} />
        </Field>
      </div>
      <FileText label="Pass certificate (PEM)" value={f.cert_pem} onChange={v => set('cert_pem', v)} accept=".pem,.crt,.cer"
        placeholder="-----BEGIN CERTIFICATE-----" testId={testPrefix + '-cert'} />
      <FileText label="Its private key (PEM, no password)" value={f.key_pem} onChange={v => set('key_pem', v)} accept=".pem,.key"
        placeholder="-----BEGIN PRIVATE KEY-----" testId={testPrefix + '-key'} />
      <FileText label="Apple WWDR certificate (PEM)" value={f.wwdr_pem} onChange={v => set('wwdr_pem', v)} accept=".pem,.crt,.cer"
        placeholder="-----BEGIN CERTIFICATE-----" testId={testPrefix + '-wwdr'} />
      <p className="text-sm text-muted-foreground">
        From the Apple Developer site: Identifiers, Pass Type IDs, then Create Certificate. Export the certificate and key from
        Keychain as PEM (openssl pkcs12 -in cert.p12 -nodes). The WWDR certificate is Apple's G4 intermediate.
      </p>
      <ErrorNote error={error} />
      <Btn type="submit" kind="main" busy={saving} disabled={!ready} data-testid={testPrefix + '-save'}>{saving ? 'Checking' : 'Check and save'}</Btn>
    </form>
  )
}

export function GoogleWalletForm({ onSave, saving, error, testPrefix = 'wallet-google' }) {
  const [f, setF] = useState({ issuer_id: '', service_account: '' })
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const ready = f.issuer_id.trim() && f.service_account.trim()
  return (
    <form className="space-y-4" autoComplete="off" onSubmit={e => { e.preventDefault(); if (ready) onSave(f) }}>
      <Field label="Issuer ID">
        <input value={f.issuer_id} onChange={e => set('issuer_id', e.target.value.replace(/\D/g, ''))} inputMode="numeric"
          placeholder="The number on the Google Pay & Wallet Console" className={inputCls} data-testid={testPrefix + '-issuer'} />
      </Field>
      <FileText label="Service account key (JSON)" value={f.service_account} onChange={v => set('service_account', v)} accept=".json,application/json"
        placeholder='{ "client_email": "...", "private_key": "..." }' testId={testPrefix + '-account'} />
      <p className="text-sm text-muted-foreground">
        In Google Cloud, make a service account and a JSON key for it; in the Google Pay & Wallet Console, add the account's
        email under Users with Developer access.
      </p>
      <ErrorNote error={error} />
      <Btn type="submit" kind="main" busy={saving} disabled={!ready} data-testid={testPrefix + '-save'}>{saving ? 'Checking' : 'Check and save'}</Btn>
    </form>
  )
}
