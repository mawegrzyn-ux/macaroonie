// The preview ("staging" in the code): the website as it was last saved, at an
// address of its own, before it is published. Its window: open it, copy its
// address, and the password it can ask for. Manage on Website only.

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Eye, EyeOff } from 'lucide-react'
import { useApi } from '@/lib/api'
import { whenInWords } from '@/components/website-builder/publishWords'
import { refusalText } from '@/components/website-builder/pages/formParts'
import { Ask, Btn, Chip, ErrorNote, Field, IconBtn, Modal, Note, btnCls, inputCls } from '@/components/kit'
import { CopyChip } from './copy'

/**
 * Whether the preview asks for a password, and its address
 * (GET /website/tenant-site/staging-access). Never the password itself.
 */
export function usePreviewAccess() {
  const api = useApi()
  return useQuery({
    queryKey: ['staging-access'],
    queryFn: () => api.get('/website/tenant-site/staging-access'),
  })
}

export const previewUrl = (site, access) => (site?.subdomain_slug
  ? access?.url || 'https://staging-' + site.subdomain_slug + '.macaroonie.com/'
  : null)

/**
 * open(e, path): the onClick of a link to the preview. With a password it
 * opens a 10-minute signed link from the API instead (POST
 * /website/tenant-site/staging-link), so staff go straight in, on `path` when
 * given: the key works on any address of the preview, which drops it once the
 * cookie is set. The tab is opened during the tap, so it isn't blocked as a
 * pop-up, then sent to the link once it arrives.
 */
export function useOpenPreview(access) {
  const api = useApi()
  const [error, setError] = useState(null)
  async function open(e, path) {
    setError(null)
    if (!access?.protected) return
    e.preventDefault()
    const w = window.open('', '_blank')
    try {
      const { url } = await api.post('/website/tenant-site/staging-link', {})
      const u = new URL(url)
      if (path) u.pathname = path
      if (w) { w.opener = null; w.location.href = u.toString() }
      else window.open(u.toString(), '_blank', 'noopener')
    } catch (err) {
      w?.close()
      setError({ message: 'The preview didn\'t open. Try again. ' + refusalText(err) })
    }
  }
  return { open, error }
}

export default function PreviewWindow({ site, path = '/', onClose }) {
  const { data: access, error: unread, refetch } = usePreviewAccess()
  const preview = useOpenPreview(access)
  const url = previewUrl(site, access)
  const [form, setForm] = useState(null)   // null | { pw } while the password is being set
  const there = url && (path === '/' ? url : new URL(path, url).toString())
  return (
    <Modal title="Preview" onClose={onClose} testid="staging-window" dirty={!!form?.pw}
      footer={url && (
        <>
          <a href={there} target="_blank" rel="noopener" onClick={e => preview.open(e, path)} className={btnCls(form ? 'plain' : 'main')} data-testid="staging-open">
            Open the preview <ExternalLink className="w-4 h-4" />
          </a>
          {preview.error && <div className="basis-full"><ErrorNote error={preview.error} /></div>}
        </>
      )}>
      <p className="text-sm">
        See the website before it is live. The preview always has what you saved last, published or not. Guests see it only once you publish.
      </p>
      {!url ? (
        <Note testid="staging-no-address">The website has no address yet, so it has no preview. Give it one under Web address first.</Note>
      ) : (
        <>
          <Field group label="Its address, to send to someone" hint={'It never shows on Google.' + (access?.protected ? ' They need the password too.' : '')}>
            <CopyChip value={url} what="the preview's address" testid="staging-address" />
          </Field>
          {unread && !access && (
            <div className="space-y-2">
              <ErrorNote error={{ message: 'Couldn\'t read whether it has a password: ' + refusalText(unread) }} />
              <Btn onClick={() => refetch()}>Try again</Btn>
            </div>
          )}
          {access && <Password access={access} form={form} setForm={setForm} />}
        </>
      )}
    </Modal>
  )
}

/** The preview's password: add, change, remove (removing asks first). */
function Password({ access, form, setForm }) {
  const api = useApi()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(false)
  const [show, setShow] = useState(false)
  const save = useMutation({
    mutationFn: password => api.put('/website/tenant-site/staging-access', { password }),
    onSuccess: data => { qc.setQueryData(['staging-access'], data); setForm(null); setAsking(false); setShow(false) },
  })
  const error = !save.error ? null : {
    message: save.error.status === 403 ? 'Only people who can change the website can change its preview\'s password.' : 'Not saved. ' + refusalText(save.error),
  }
  const short = !form || form.pw.length < 6 || !form.pw.trim()
  const start = fn => { save.reset(); fn() }
  return (
    <div className="border-t pt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-bold">Password</h3>
        <Chip tone={access.protected ? 'done' : 'plain'}>{access.protected ? 'On' : 'None'}</Chip>
      </div>
      <p className="text-sm text-muted-foreground">
        {access.protected
          ? 'Visitors to the preview are asked for it. Open the preview from here and you go straight in.' +
            (access.updated_at ? ' Set ' + whenInWords(access.updated_at) + (access.updated_by ? ' by ' + access.updated_by : '') + '.' : '')
          : 'Without one, anyone who has the address can see changes you haven\'t published.'}
      </p>
      {save.isSuccess && !form && !asking && (
        <Note tone="done" testid="staging-password-done">
          {save.variables === null
            ? 'Password removed. Anyone with the address can see the preview again.'
            : 'Password saved. Anyone who was looking at the preview needs the new one.'}
        </Note>
      )}
      {form ? (
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (!short) save.mutate(form.pw) }}>
          <Field label={access.protected ? 'New password' : 'Password'} hint="6 characters or more. Tell it to whoever needs to see the preview.">
            <span className="flex items-center gap-2">
              <input type={show ? 'text' : 'password'} value={form.pw} autoComplete="new-password" maxLength={200} autoFocus
                onChange={e => setForm({ pw: e.target.value })} className={inputCls} data-testid="staging-password" />
              <IconBtn icon={show ? EyeOff : Eye} label={show ? 'Hide the password' : 'Show the password'} onClick={() => setShow(v => !v)} />
            </span>
          </Field>
          <ErrorNote error={error} />
          <div className="flex flex-wrap gap-2">
            <Btn kind="main" type="submit" busy={save.isPending} disabled={short}>Save password</Btn>
            <Btn disabled={save.isPending} onClick={() => start(() => setForm(null))}>Cancel</Btn>
          </div>
        </form>
      ) : asking ? (
        <Ask title="Remove the password?" text="Anyone who has the address will see changes you haven't published."
          yes="Yes, remove it" busy={save.isPending} error={error} testid="staging-password-remove"
          onYes={() => save.mutate(null)} onNo={() => start(() => setAsking(false))} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Btn onClick={() => start(() => setForm({ pw: '' }))}>{access.protected ? 'Change the password' : 'Add a password'}</Btn>
          {access.protected && <Btn kind="quiet" onClick={() => start(() => setAsking(true))}>Remove the password</Btn>}
        </div>
      )}
      <p className="text-sm text-muted-foreground" data-testid="staging-password-previews">
        Preview links (Publish, Preview links) work without this password, whatever you change here.
      </p>
    </div>
  )
}
